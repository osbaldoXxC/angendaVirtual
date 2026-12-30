import { randomUUID } from "node:crypto";
import { setTimeout as pause } from "node:timers/promises";
import type { Readable } from "node:stream";
import type { Prisma, PrismaClient } from "@prisma/client";
import { z } from "zod";
import { authenticateAccessToken } from "./session-tokens.js";
import { runAgendaMutation } from "./calendar-repository.js";
import { bindRunningText, type Dispatch } from "./nlu-running-job.js";
import { digestOpaqueToken, generateOpaqueToken } from "./opaque-token.js";
import { currentExecution, type TextInference } from "./nlu-python-worker.js";
import { nluStoppedBeforeInference } from "./nlu-queue-policy.js";
import { authorizedScope as authorizeExecutionScope } from "./nlu-text-turn.js";
import type { createNluAdmissionExperiment } from "./nlu-redis-coordinator.js";
import { NluReviewSession } from "./nlu-review-session.js";
import { correction, type VoiceLearning } from "./voice-learning.js";
import { VoiceReviewSession } from "./voice-review-session.js";
import { createAriPersonalizationStore } from "./ari-personalization-store.js";
import { ariTimeSnapshot } from "./ari-time-evidence.js";
import { suggestAriSlots } from "./ari-conflict-slots.js";
import type {
  LiveTranscription,
  WavTranscription,
} from "./stt-python-worker.js";
import { PassThrough } from "node:stream";
import {
  purgeExpiredPrivateHistory,
  recordPrivateHistoryTurn,
} from "./nlu-history.js";
import {
  nluFeedbackInput,
  purgeExpiredNluFeedback,
  recordNluFeedback,
} from "./nlu-feedback.js";

const input = z.strictObject({
  kind: z.enum(["NLU", "STT"]),
  ownerId: z.uuid().transform((v) => v.toLowerCase()),
});
const identifier = z.uuid().transform((v) => v.toLowerCase());
type Result =
  | { status: "admitted"; jobId: string; scope?: MlAdmissionScope }
  | {
      status:
        | "saturated"
        | "unauthorized"
        | "not-found"
        | "unavailable"
        | "invalid"
        | "cancelled"
        | "cancellation-pending";
    };

type MlAdmissionScope = {
  actorId: string;
  sessionId: string;
  ownerId: string;
  linkRevision: number | null;
};

type MlAdmissionQueue = {
  admit(
    jobId: string,
    actorId: string,
  ): Promise<"admitted" | "saturated" | "unavailable">;
};

async function lockCoordinator(tx: Prisma.TransactionClient): Promise<boolean> {
  const rows = await tx.$queryRaw<
    Array<{ singleton: boolean }>
  >`SELECT singleton FROM ml_coordinator WHERE singleton = TRUE FOR UPDATE`;
  return rows.length === 1;
}

async function expireWaiting(
  tx: Prisma.TransactionClient,
  now: Date,
): Promise<void> {
  await tx.$executeRaw`
    UPDATE ml_jobs SET status = 'EXPIRED', terminal_at = wait_until
    WHERE status = 'WAITING' AND wait_until <= ${now.toISOString()}::timestamptz
  `;
  // Once processing times out the slot is retained until actual stop is proven.
  await tx.$executeRaw`
    UPDATE ml_jobs SET status = 'STOP_REQUIRED'
    WHERE status = 'RUNNING' AND execution_until <= ${now.toISOString()}::timestamptz
  `;
}

const terminalRetentionMs = 15 * 60_000;
const coordinatorRetryDelaysMs = [0, 100, 250, 500];

async function deleteExpiredJobs(tx: Prisma.TransactionClient, now: Date) {
  const cutoff = new Date(now.getTime() - terminalRetentionMs).toISOString();
  return tx.$executeRaw`
    WITH eligible AS (
      SELECT job.id
      FROM ml_jobs job
      WHERE (
        job.terminal_at <= ${cutoff}::timestamptz
        OR (job.status = 'WAITING' AND job.wait_until <= ${cutoff}::timestamptz)
      )
      AND NOT EXISTS (
        SELECT 1 FROM ml_coordinator coordinator
        WHERE coordinator.active_job_id = job.id
      )
      ORDER BY COALESCE(job.terminal_at, job.wait_until), job.id
      LIMIT 100
      FOR UPDATE OF job SKIP LOCKED
    )
    DELETE FROM ml_jobs job USING eligible WHERE job.id = eligible.id
  `;
}

/** Trusted maintenance for idle hosts. Active and stop-required work retains
 * its slot. The same recovery authority protects deletion and admission. */
export async function purgeExpiredMlJobs(
  prisma: PrismaClient,
  clock: () => Date,
) {
  return runAgendaMutation(prisma, async (tx, admit) => {
    if (!(await lockCoordinator(tx))) return { status: "unavailable" as const };
    await admit();
    return {
      status: "purged" as const,
      jobs: await deleteExpiredJobs(tx, clock()),
    };
  });
}

/** Host-owned retention loop. The protected cleaners decide whether deletion
 * is authorized. A maintenance failure leaves the rows for the next sweep. */
export function startMlRetentionMaintenance(
  prisma: PrismaClient,
  clock: () => Date,
  intervalMs = 60_000,
) {
  if (
    !Number.isSafeInteger(intervalMs) ||
    intervalMs < 1000 ||
    intervalMs > 60_000
  )
    throw new RangeError(
      "Expected a retention interval between 1 and 60 seconds",
    );
  let stopped = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let active: Promise<void> | undefined;

  function scheduleSweep() {
    timer = setTimeout(() => {
      active = sweep();
    }, intervalMs);
    timer.unref();
  }

  async function sweep() {
    await purgeExpiredMlJobs(prisma, clock).catch(() => undefined);
    if (stopped) return;
    await purgeExpiredPrivateHistory(prisma).catch(() => undefined);
    if (stopped) return;
    await purgeExpiredNluFeedback(prisma).catch(() => undefined);
    if (!stopped) scheduleSweep();
  }

  scheduleSweep();
  return async function stop() {
    stopped = true;
    clearTimeout(timer);
    await active;
  };
}

async function authorizedScope(
  tx: Prisma.TransactionClient,
  userId: string,
  ownerId: string,
): Promise<boolean> {
  const [calendar] = await tx.$queryRaw<Array<{ id: string }>>`
    SELECT id FROM calendars WHERE owner_id = ${ownerId}::uuid FOR UPDATE
  `;
  if (!calendar) return false;
  if (ownerId === userId) return true;
  const [link] = await tx.$queryRaw<Array<{ status: string }>>`
    SELECT status::text AS status FROM owner_assistant_links
    WHERE owner_id = ${ownerId}::uuid AND assistant_id = ${userId}::uuid FOR UPDATE
  `;
  return link?.status === "ACTIVE";
}

/** Admission stores only scoped metadata, never text, audio or results. */
export async function admitMlJob(
  prisma: PrismaClient,
  accessToken: unknown,
  body: unknown,
  clock: () => Date,
  queue?: MlAdmissionQueue,
): Promise<Result> {
  const parsed = input.safeParse(body);
  if (!parsed.success) return { status: "invalid" };
  const result = await runAgendaMutation<Result | { status: "state-conflict" }>(
    prisma,
    async (tx, admit) => {
      const actor = await authenticateAccessToken(tx, accessToken, clock);
      if (!actor) return { status: "unauthorized" };
      if (!(await authorizedScope(tx, actor.userId, parsed.data.ownerId)))
        return { status: "not-found" };
      if (!(await lockCoordinator(tx))) return { status: "unavailable" };
      const current = await authenticateAccessToken(tx, accessToken, clock);
      if (!current || current.sessionId !== actor.sessionId)
        return { status: "unauthorized" };
      const now = clock();
      let linkRevision: number | null = null;
      if (queue && actor.userId !== parsed.data.ownerId) {
        const [link] = await tx.$queryRaw<Array<{ revision: number }>>`
          SELECT revision FROM owner_assistant_links
          WHERE owner_id = ${parsed.data.ownerId}::uuid AND assistant_id = ${actor.userId}::uuid
        `;
        if (!link) return { status: "not-found" };
        linkRevision = link.revision;
      }
      if (!queue) {
        const [counts] = await tx.$queryRaw<
          Array<{ global_count: number; user_count: number }>
        >`
          SELECT COUNT(*)::int AS global_count,
            COUNT(*) FILTER (WHERE user_id = ${actor.userId}::uuid)::int AS user_count
          FROM ml_jobs WHERE status = 'WAITING' AND wait_until > ${now.toISOString()}::timestamptz
        `;
        if (!counts || counts.global_count >= 20 || counts.user_count >= 5)
          return { status: "state-conflict" };
      }
      await admit();
      const jobId = randomUUID(),
        waitUntil = new Date(now.getTime() + 60_000);
      if (queue) {
        const decision = await queue.admit(jobId, actor.userId);
        if (decision === "saturated") return { status: "state-conflict" };
        if (decision !== "admitted") return { status: "unavailable" };
      }
      await deleteExpiredJobs(tx, now);
      await expireWaiting(tx, now);
      await tx.$executeRaw`
      INSERT INTO ml_jobs (id, user_id, session_id, owner_id, kind, status, admitted_at, wait_until)
      VALUES (${jobId}::uuid, ${actor.userId}::uuid, ${actor.sessionId}::uuid, ${parsed.data.ownerId}::uuid,
        ${parsed.data.kind}, 'WAITING', ${now.toISOString()}::timestamptz, ${waitUntil.toISOString()}::timestamptz)
    `;
      return queue
        ? {
            status: "admitted",
            jobId,
            scope: {
              actorId: actor.userId,
              sessionId: actor.sessionId,
              ownerId: parsed.data.ownerId,
              linkRevision,
            },
          }
        : { status: "admitted", jobId };
    },
  );
  return result.status === "state-conflict" ? { status: "saturated" } : result;
}

/** Cancel pending work immediately. Active work keeps its global slot until
 * an independently confirmed stop; no timeout or cancellation frees it. */
export async function cancelMlJob(
  prisma: PrismaClient,
  accessToken: unknown,
  jobId: string,
  clock: () => Date,
) {
  const { status } = await cancelMlJobForActor(
    prisma,
    accessToken,
    jobId,
    clock,
  );
  return { status };
}

type AcceptedCancellation = {
  status: "cancelled" | "cancellation-pending";
  actorId: string;
};

async function cancelMlJobForActor(
  prisma: PrismaClient,
  accessToken: unknown,
  jobId: string,
  clock: () => Date,
): Promise<
  | AcceptedCancellation
  | { status: "unauthorized" | "not-found" | "unavailable" | "invalid" }
> {
  const parsed = identifier.safeParse(jobId);
  if (!parsed.success) return { status: "invalid" };
  const result = await runAgendaMutation<
    | AcceptedCancellation
    | { status: "unauthorized" | "not-found" | "unavailable" }
    | {
        status: "state-conflict";
        cancellation: AcceptedCancellation;
      }
  >(prisma, async (tx, admit) => {
    const actor = await authenticateAccessToken(tx, accessToken, clock);
    if (!actor) return { status: "unauthorized" };
    const [scope] = await tx.$queryRaw<Array<{ owner_id: string }>>`
      SELECT owner_id FROM ml_jobs WHERE id = ${parsed.data}::uuid
        AND user_id = ${actor.userId}::uuid AND session_id = ${actor.sessionId}::uuid
    `;
    if (!scope) return { status: "not-found" };
    // Revoking a delegation must not prevent the submitting session from
    // cancelling its own job. Lock the scope in the same order as admission;
    // this grants no permission to inspect results or start processing.
    await authorizedScope(tx, actor.userId, scope.owner_id);
    if (!(await lockCoordinator(tx))) return { status: "unavailable" };
    const [job] = await tx.$queryRaw<
      Array<{
        status: string;
        wait_until_ms: bigint;
        terminal_at_ms: bigint | null;
      }>
    >`
      SELECT status, (extract(epoch FROM wait_until) * 1000)::bigint AS wait_until_ms,
        (extract(epoch FROM terminal_at) * 1000)::bigint AS terminal_at_ms FROM ml_jobs
      WHERE id = ${parsed.data}::uuid AND user_id = ${actor.userId}::uuid AND session_id = ${actor.sessionId}::uuid
        AND owner_id = ${scope.owner_id}::uuid FOR UPDATE
    `;
    if (!job) return { status: "not-found" };
    const current = await authenticateAccessToken(tx, accessToken, clock);
    if (!current || current.sessionId !== actor.sessionId)
      return { status: "unauthorized" };
    const now = clock().getTime();
    if (
      job.terminal_at_ms !== null &&
      now - Number(job.terminal_at_ms) >= terminalRetentionMs
    )
      return { status: "not-found" };
    if (job.status === "WAITING") {
      const status = Number(job.wait_until_ms) <= now ? "EXPIRED" : "CANCELLED";
      const terminalAt = status === "EXPIRED" ? Number(job.wait_until_ms) : now;
      if (now - terminalAt >= terminalRetentionMs)
        return { status: "not-found" };
      await admit();
      await tx.$executeRaw`UPDATE ml_jobs SET status = ${status}, terminal_at = ${new Date(terminalAt).toISOString()}::timestamptz WHERE id = ${parsed.data}::uuid`;
      return { status: "cancelled", actorId: actor.userId };
    }
    if (job.status === "RUNNING") {
      await admit();
      await tx.$executeRaw`UPDATE ml_jobs SET status = 'CANCEL_REQUESTED' WHERE id = ${parsed.data}::uuid`;
      return { status: "cancellation-pending", actorId: actor.userId };
    }
    return {
      status: "state-conflict",
      cancellation: {
        status:
          job.status === "CANCEL_REQUESTED" || job.status === "STOP_REQUIRED"
            ? "cancellation-pending"
            : "cancelled",
        actorId: actor.userId,
      },
    };
  });
  return result.status === "state-conflict" ? result.cancellation : result;
}

/** Polling does not renew either deadline or terminal retention. */
export async function getMlJobStatus(
  prisma: PrismaClient,
  accessToken: unknown,
  jobId: string,
  clock: () => Date,
): Promise<{ status: string }> {
  const parsed = identifier.safeParse(jobId);
  if (!parsed.success) return { status: "invalid" };
  return prisma.$transaction(async (tx) => {
    const actor = await authenticateAccessToken(tx, accessToken, clock);
    if (!actor) return { status: "unauthorized" };
    const [scope] = await tx.$queryRaw<Array<{ owner_id: string }>>`
      SELECT owner_id FROM ml_jobs WHERE id = ${parsed.data}::uuid
        AND user_id = ${actor.userId}::uuid AND session_id = ${actor.sessionId}::uuid
    `;
    if (!scope || !(await authorizedScope(tx, actor.userId, scope.owner_id)))
      return { status: "not-found" };
    if (!(await lockCoordinator(tx))) return { status: "unavailable" };
    const [job] = await tx.$queryRaw<
      Array<{
        status: string;
        wait_until_ms: bigint;
        execution_until_ms: bigint | null;
        terminal_at_ms: bigint | null;
      }>
    >`
      SELECT status, (extract(epoch FROM wait_until) * 1000)::bigint AS wait_until_ms,
        (extract(epoch FROM execution_until) * 1000)::bigint AS execution_until_ms,
        (extract(epoch FROM terminal_at) * 1000)::bigint AS terminal_at_ms
      FROM ml_jobs WHERE id = ${parsed.data}::uuid
        AND user_id = ${actor.userId}::uuid AND session_id = ${actor.sessionId}::uuid AND owner_id = ${scope.owner_id}::uuid FOR UPDATE
    `;
    const current = await authenticateAccessToken(tx, accessToken, clock);
    if (!current || current.sessionId !== actor.sessionId)
      return { status: "unauthorized" };
    if (!job) return { status: "not-found" };
    const now = clock().getTime();
    const expiredWaiting =
      job.status === "WAITING" && Number(job.wait_until_ms) <= now;
    const terminalAt = expiredWaiting ? job.wait_until_ms : job.terminal_at_ms;
    if (terminalAt !== null && now - Number(terminalAt) >= terminalRetentionMs)
      return { status: "not-found" };
    if (expiredWaiting) return { status: "EXPIRED" };
    if (
      job.status === "RUNNING" &&
      job.execution_until_ms !== null &&
      Number(job.execution_until_ms) <= now
    )
      return { status: "STOP_REQUIRED" };
    return { status: job.status };
  });
}

type Promotion =
  | { status: "running"; kind: "NLU" | "STT"; dispatch: Dispatch }
  | {
      status: "undispatched";
      grant: Pick<Dispatch, "jobId" | "generation" | "executionToken">;
    }
  | { status: "unavailable" };

/** Project the already-selected Redis grant into the durable execution fence.
 * This operation never selects a pending job or creates another active grant. */
export async function promoteMlJob(
  prisma: PrismaClient,
  input: {
    jobId: string;
    grantId: string;
    deadlineMs: number;
    accessToken: string;
    linkRevision: number | null;
    signal: AbortSignal;
    isCoordinatorCurrent: (jobId: string, grantId: string) => Promise<boolean>;
  },
  clock: () => Date,
): Promise<Promotion> {
  const jobId = identifier.safeParse(input.jobId);
  const grantId = identifier.safeParse(input.grantId);
  if (
    !jobId.success ||
    !grantId.success ||
    !Number.isSafeInteger(input.deadlineMs)
  )
    return { status: "unavailable" };
  const startedAt = new Date(input.deadlineMs - 60_000);
  const executionUntil = new Date(input.deadlineMs);
  const requestedAt = clock();
  if (!(requestedAt >= startedAt && requestedAt < executionUntil))
    return { status: "unavailable" };
  const active = async () =>
    !input.signal.aborted &&
    (await input
      .isCoordinatorCurrent(jobId.data, grantId.data)
      .catch(() => false)) &&
    !input.signal.aborted;
  if (!(await active())) return { status: "unavailable" };
  let stagedGrant:
    Pick<Dispatch, "jobId" | "generation" | "executionToken"> | undefined;
  const promoted = await runAgendaMutation<Promotion>(
    prisma,
    async (tx, admit) => {
      const actor = await authenticateAccessToken(tx, input.accessToken, clock);
      if (!actor) return { status: "unavailable" };
      const [scope] = await tx.$queryRaw<Array<{ owner_id: string }>>`
      SELECT owner_id FROM ml_jobs WHERE id = ${jobId.data}::uuid
        AND user_id = ${actor.userId}::uuid AND session_id = ${actor.sessionId}::uuid
    `;
      if (!scope || !(await authorizedScope(tx, actor.userId, scope.owner_id)))
        return { status: "unavailable" };
      if (scope.owner_id !== actor.userId) {
        const [link] = await tx.$queryRaw<Array<{ revision: number }>>`
        SELECT revision FROM owner_assistant_links
        WHERE owner_id = ${scope.owner_id}::uuid AND assistant_id = ${actor.userId}::uuid
      `;
        if (!link || link.revision !== input.linkRevision)
          return { status: "unavailable" };
      } else if (input.linkRevision !== null) {
        return { status: "unavailable" };
      }
      const [coordinator] = await tx.$queryRaw<
        Array<{ generation: bigint; active_job_id: string | null }>
      >`SELECT generation, active_job_id FROM ml_coordinator WHERE singleton = TRUE FOR UPDATE`;
      if (!coordinator || coordinator.active_job_id !== null)
        return { status: "unavailable" };
      const [job] = await tx.$queryRaw<Array<{ kind: "NLU" | "STT" }>>`
      SELECT kind FROM ml_jobs WHERE id = ${jobId.data}::uuid AND status = 'WAITING'
        AND user_id = ${actor.userId}::uuid AND session_id = ${actor.sessionId}::uuid
        AND owner_id = ${scope.owner_id}::uuid AND admitted_at <= ${startedAt.toISOString()}::timestamptz
        AND wait_until > ${startedAt.toISOString()}::timestamptz FOR UPDATE
    `;
      const now = clock();
      const current = await authenticateAccessToken(
        tx,
        input.accessToken,
        clock,
      );
      if (
        !job ||
        current?.sessionId !== actor.sessionId ||
        !(now >= startedAt && now < executionUntil)
      )
        return { status: "unavailable" };
      await admit();
      if (!(await active())) return { status: "unavailable" };
      const generation = coordinator.generation + 1n;
      const executionToken = generateOpaqueToken();
      const digest = digestOpaqueToken(executionToken);
      await tx.$executeRaw`
      UPDATE ml_jobs SET status = 'RUNNING', started_at = ${startedAt.toISOString()}::timestamptz,
        execution_until = ${executionUntil.toISOString()}::timestamptz, generation = ${generation}, execution_digest = ${digest}
      WHERE id = ${jobId.data}::uuid
    `;
      await tx.$executeRaw`
      UPDATE ml_coordinator SET generation = ${generation}, active_job_id = ${jobId.data}::uuid
      WHERE singleton = TRUE
    `;
      stagedGrant = { jobId: jobId.data, generation, executionToken };
      return {
        status: "running",
        kind: job.kind,
        dispatch: {
          ...stagedGrant,
          signal: input.signal,
          actorId: actor.userId,
          ownerId: scope.owner_id,
          sessionId: actor.sessionId,
          linkRevision: input.linkRevision,
          isCoordinatorCurrent: active,
        },
      };
    },
  ).catch(async (error: unknown) => {
    // The transaction may have committed before its response was lost.
    // This host has never dispatched the worker. The durable fence permits
    // settlement only if the exact staged grant became current.
    if (stagedGrant) {
      const settled = await settleStoppedMlGrantWithRetry(
        prisma,
        stagedGrant,
        "failed",
        clock,
      );
      if (settled.status === "finished")
        return { status: "unavailable" as const };
      if (settled.status === "unavailable")
        return { status: "undispatched" as const, grant: stagedGrant };
    }
    throw error;
  });
  if (promoted.status !== "running" || (await active())) return promoted;
  // The durable grant committed, but this caller has never started a worker.
  // Close that exact grant under the same write authority before returning.
  const settled = await settleStoppedMlGrantWithRetry(
    prisma,
    promoted.dispatch,
    "failed",
    clock,
  );
  if (settled.status === "unavailable") {
    const { jobId, generation, executionToken } = promoted.dispatch;
    return {
      status: "undispatched",
      grant: { jobId, generation, executionToken },
    };
  }
  return { status: "unavailable" };
}

/** The worker host calls this only after the process has actually stopped.
 * Release the Redis grant only after the durable fence reports completion. */
export async function finishStoppedMlGrant(
  prisma: PrismaClient,
  grant: Pick<Dispatch, "jobId" | "generation" | "executionToken">,
  outcome: "succeeded" | "failed",
  clock: () => Date,
) {
  const result = await settleStoppedMlGrant(prisma, grant, outcome, clock);
  return result.status === "finished"
    ? { status: "finished" as const }
    : result;
}

type TerminalMlState = "CANCELLED" | "EXPIRED" | "SUCCEEDED" | "FAILED";
const terminalMlStates = new Set<string>([
  "CANCELLED",
  "EXPIRED",
  "SUCCEEDED",
  "FAILED",
]);

function isTerminalMlState(status: string): status is TerminalMlState {
  return terminalMlStates.has(status);
}

async function settleStoppedMlGrant(
  prisma: PrismaClient,
  grant: Pick<Dispatch, "jobId" | "generation" | "executionToken">,
  outcome: "succeeded" | "failed",
  clock: () => Date,
) {
  const digest = digestOpaqueToken(grant.executionToken);
  const result = await runAgendaMutation<
    | { status: "finished"; terminal: TerminalMlState }
    | { status: "state-conflict"; outcome: "stale" }
    | {
        status: "state-conflict";
        outcome: "finished";
        terminal: TerminalMlState;
      }
  >(prisma, async (tx, admit) => {
    const [coordinator] = await tx.$queryRaw<
      Array<{ generation: bigint; active_job_id: string | null }>
    >`SELECT generation, active_job_id FROM ml_coordinator WHERE singleton = TRUE FOR UPDATE`;
    if (coordinator?.generation !== grant.generation)
      return { status: "state-conflict", outcome: "stale" };
    const [job] = await tx.$queryRaw<
      Array<{ status: string; execution_until_ms: bigint }>
    >`
        SELECT status, (extract(epoch FROM execution_until) * 1000)::bigint AS execution_until_ms
        FROM ml_jobs WHERE id = ${grant.jobId}::uuid
          AND generation = ${grant.generation} AND execution_digest = ${digest} FOR UPDATE
      `;
    if (!job) return { status: "state-conflict", outcome: "stale" };
    if (coordinator.active_job_id === null && isTerminalMlState(job.status))
      return {
        status: "state-conflict",
        outcome: "finished",
        terminal: job.status,
      };
    if (
      coordinator.active_job_id !== grant.jobId ||
      !["CANCEL_REQUESTED", "STOP_REQUIRED", "RUNNING"].includes(job.status)
    )
      return { status: "state-conflict", outcome: "stale" };

    await admit();
    const now = clock();
    const expired =
      job.status === "STOP_REQUIRED" ||
      Number(job.execution_until_ms) <= now.getTime();
    const status =
      job.status === "CANCEL_REQUESTED"
        ? "CANCELLED"
        : expired
          ? "EXPIRED"
          : outcome === "succeeded"
            ? "SUCCEEDED"
            : "FAILED";
    await tx.$executeRaw`
        UPDATE ml_jobs SET status = ${status}, terminal_at = ${now.toISOString()}::timestamptz WHERE id = ${grant.jobId}::uuid
      `;
    await tx.$executeRaw`UPDATE ml_coordinator SET active_job_id = NULL WHERE singleton = TRUE`;
    return { status: "finished", terminal: status };
  });
  if (result.status !== "state-conflict") return result;
  return result.outcome === "finished"
    ? { status: "finished" as const, terminal: result.terminal }
    : { status: "stale" as const };
}

/** A stopped worker can reconcile the same fenced write after short
 * PostgreSQL contention. Neither inference nor domain mutations are replayed. */
async function settleStoppedMlGrantWithRetry(
  prisma: PrismaClient,
  grant: Pick<Dispatch, "jobId" | "generation" | "executionToken">,
  outcome: "succeeded" | "failed",
  clock: () => Date,
) {
  for (const delay of coordinatorRetryDelaysMs) {
    if (delay) await pause(delay);
    const result = await settleStoppedMlGrant(
      prisma,
      grant,
      outcome,
      clock,
    ).catch(() => ({ status: "unavailable" as const }));
    if (result.status !== "unavailable") return result;
  }
  return { status: "unavailable" as const };
}

const textSubmission = z.strictObject({
  ownerId: identifier,
  text: z
    .string()
    .trim()
    .min(1)
    .max(1024)
    .refine(
      (value) => !/[\r\n]/.test(value) && Array.from(value).length <= 512,
    ),
  controls: z
    .array(
      z.strictObject({
        timeZone: z.string().max(128).optional(),
        visibility: z.enum(["PRIVATE", "SHARED"]).optional(),
      }),
    )
    .max(5),
  continuationId: identifier.nullish(),
  conversationId: identifier.nullish(),
});
type QueuedScope = {
  accessToken: string;
  scope: MlAdmissionScope;
  account: string;
  abort: AbortController;
};
type QueuedText = QueuedScope &
  z.output<typeof textSubmission> & { kind: "text" };
const voiceUnavailable = { status: "unavailable" } as const;
type VoiceOutcome =
  | Awaited<ReturnType<VoiceReviewSession["contribute"]>>
  | Awaited<ReturnType<VoiceReviewSession["hearConfirmation"]>>
  | Awaited<ReturnType<VoiceReviewSession["transcribe"]>>
  | Awaited<ReturnType<VoiceReviewSession["prepareReviewed"]>>;
type QueuedVoice = QueuedScope & {
  kind: "STT" | "NLU";
  run: (dispatch: Dispatch, infer: TextInference) => Promise<VoiceOutcome>;
  complete: (value: VoiceOutcome) => void;
};
type QueuedJob = QueuedText | QueuedVoice;
type VoiceConversation = {
  scope: MlAdmissionScope;
  review: VoiceReviewSession;
  cancel: AbortController;
  expires: ReturnType<typeof setTimeout>;
  running: boolean;
  live?: {
    turnId: string;
    audio: PassThrough;
    cancel: AbortController;
    ready: boolean;
    ended: boolean;
    seq: number;
    length: number;
    partial: string;
  };
};
const liveStart = z.strictObject({
  revision: z.number().int().positive(),
  proposalId: z.uuid().optional(),
});
const liveControl = z.discriminatedUnion("action", [
  z.strictObject({ action: z.literal("state") }),
  z.strictObject({
    action: z.literal("finish"),
    seq: z.number().int().min(1).max(256),
  }),
  z.strictObject({
    action: z.literal("frame"),
    seq: z.number().int().min(0).max(255),
    pcm: z
      .string()
      .min(4)
      .max(10924)
      .regex(/^[A-Za-z0-9+/]+={0,2}$/u),
  }),
]);
const voicePreparation = textSubmission
  .omit({ ownerId: true, continuationId: true, conversationId: true })
  .extend({
    revision: z.number().int().positive(),
  });

/** Hosts one volatile turn pool next to the shared Redis scheduler. The supplied
 * account mapping must remain identical across sessions using this scheduler. */
export function createMlTextRuntime(input: {
  prisma: PrismaClient;
  redis: ReturnType<typeof createNluAdmissionExperiment>;
  opaqueAccount: (actorId: string) => string;
  infer: TextInference;
  clock: () => Date;
  feedbackEnabled?: boolean;
  transcribe?: WavTranscription;
  transcribeLive?: LiveTranscription;
  learnVoice?: VoiceLearning;
  ariPersonalizationEnabled?: boolean;
}) {
  const { prisma, redis, opaqueAccount, infer, clock } = input;
  const transcribe = input.transcribe;
  const personalization = createAriPersonalizationStore(prisma, clock);
  const learningAction = z.strictObject({
    action: z.enum(["enable", "pause", "erase"]),
  });
  const pending = new Map<string, QueuedJob>();
  const voices = new Map<string, VoiceConversation>();
  const results = new Map<
    string,
    {
      scope: MlAdmissionScope;
      value: Awaited<ReturnType<NluReviewSession["prepare"]>>;
      review: NluReviewSession;
      published: boolean;
      conversationId?: string | null;
    }
  >();
  const historyContinuations = new Map<
    string,
    { conversationId: string; sessionId: string }
  >();
  const admissions = new Set<Promise<unknown>>();
  let claimRequest:
    | { grantId: string; localJobIds: string[]; executionDeadline: number }
    | undefined;
  let stoppedGrant:
    | {
        jobId: string;
        redisGrants: string[];
        durable?: Pick<Dispatch, "jobId" | "generation" | "executionToken">;
      }
    | undefined;
  let running: Promise<void> | undefined;
  let executing: { id: string; job: QueuedJob } | undefined;
  let scheduled: ReturnType<typeof setTimeout> | undefined;
  let closed = false;
  let closing: Promise<void> | undefined;

  function discardResult(id: string) {
    results.get(id)?.review.close();
    results.delete(id);
  }

  function schedule(delay = 0) {
    if (
      closed ||
      scheduled ||
      running ||
      admissions.size ||
      (!pending.size && !claimRequest && !stoppedGrant)
    )
      return;
    scheduled = setTimeout(() => {
      scheduled = undefined;
      if (closed || admissions.size) return;
      running = drain().finally(() => {
        running = undefined;
        schedule(1000);
      });
    }, delay);
    scheduled.unref();
  }

  // A transcript is text only. Never persist click tokens, object IDs or permissions.
  function privateReply(
    value: Awaited<ReturnType<NluReviewSession["prepare"]>>,
  ) {
    if (value.status === "unavailable") return "";
    if (value.status !== "review")
      return value.questions.join("\n").slice(0, 4096);
    const lines: string[] = [];
    for (const view of value.views) {
      if (view.action === "CREATE_EVENT") {
        const f = view.fields;
        lines.push(
          [
            "Propuesta de creación",
            f.title,
            "startsAt" in f ? f.startsAt : f.startDate,
            f.place,
          ].join(" · "),
        );
      } else
        lines.push(
          [
            view.action === "COMPLETE_EVENT"
              ? "Propuesta de realización"
              : "Propuesta de cancelación",
            view.title,
            view.startsAt,
          ].join(" · "),
        );
    }
    if ("answers" in value)
      for (const a of value.answers) {
        lines.push([a.date, a.timeZone].join(" · "));
        if ("intervals" in a) {
          if (a.allDayBusy) lines.push("Ocupada todo el día");
          else if (!a.intervals?.length) lines.push("Sin intervalos ocupados.");
          for (const interval of a.intervals ?? [])
            lines.push(interval.startsAt + " – " + interval.endsAt);
        } else {
          if (!a.items.length) lines.push("La consulta no devolvió citas.");
          for (const item of a.items)
            lines.push(
              [
                item.title,
                "startsAt" in item ? item.startsAt : item.startDate,
              ].join(" · "),
            );
        }
        if (a.partial) lines.push("Vista parcial.");
      }
    return lines.join("\n").slice(0, 4096);
  }

  async function storeHistory(
    job: QueuedText,
    value: Awaited<ReturnType<NluReviewSession["prepare"]>>,
  ) {
    if (
      (job.continuationId === undefined && job.conversationId === undefined) ||
      value.status === "unavailable"
    )
      return;
    const previous = job.continuationId;
    const history = previous ? historyContinuations.get(previous) : undefined;
    if (
      previous &&
      history?.sessionId !== job.scope.sessionId &&
      !job.conversationId
    )
      return;
    if (history && history.sessionId !== job.scope.sessionId) return;
    const continuation =
      value.status === "clarification_required" &&
      "continuationId" in value &&
      typeof value.continuationId === "string"
        ? value.continuationId
        : undefined;
    // The same clarification is returned for unchanged input. Do not store
    // another message or renew the conversation reference for that response.
    if (
      history &&
      job.conversationId != null &&
      history.conversationId !== job.conversationId
    )
      return;
    if (previous && previous === continuation) return history?.conversationId;
    // A restart prompt did not resume the original context.
    if (
      previous &&
      !job.conversationId &&
      value.status === "clarification_required" &&
      !continuation
    )
      return;

    const replies = {
      review: "Instrucción revisada.",
      clarification_required: "Se solicitó una aclaración.",
      unsupported: "La instrucción quedó fuera del alcance de agenda.",
      split_required: "Se solicitó dividir la instrucción.",
    };
    const intents =
      value.status === "review"
        ? [
            ...value.views.map(({ action }) => action),
            ...("answers" in value ? value.answers : []).map((answer) =>
              "intervals" in answer ? "CHECK_AVAILABILITY" : "QUERY_EVENTS",
            ),
          ]
        : [];
    const result = await recordPrivateHistoryTurn(
      prisma,
      job.accessToken,
      job.scope,
      history?.conversationId ?? job.conversationId ?? undefined,
      {
        intent: intents.length === 1 ? intents[0] : undefined,
        messages: [
          { role: "user", content: job.text },
          {
            role: "assistant",
            content:
              job.conversationId === undefined
                ? replies[value.status]
                : privateReply(value) || replies[value.status],
          },
        ],
      },
      clock,
      job.conversationId !== undefined,
    );
    if (previous && history) historyContinuations.delete(previous);
    if (job.conversationId !== undefined) {
      for (const [id, entry] of historyContinuations) {
        if (entry.sessionId === job.scope.sessionId)
          historyContinuations.delete(id);
      }
    }
    if (
      !closed &&
      result.status === "recorded" &&
      continuation &&
      historyContinuations.size < 1000
    ) {
      historyContinuations.set(continuation, {
        conversationId: result.conversationId,
        sessionId: job.scope.sessionId,
      });
      const expiry = setTimeout(
        () => historyContinuations.delete(continuation),
        30 * 60_000,
      );
      expiry.unref();
    }
    if (result.status === "recorded") return result.conversationId;
  }

  function watchExecution(id: string, job: QueuedScope) {
    let stopped = false;
    let timer: ReturnType<typeof setTimeout>;
    const scheduleCheck = () => {
      timer = setTimeout(() => void check(), 1000);
      timer.unref();
    };
    async function check() {
      if (stopped || job.abort.signal.aborted) return;
      const current = await getMlJobStatus(prisma, job.accessToken, id, clock)
        .then(({ status }) => status === "RUNNING")
        .catch(() => false);
      if (stopped || job.abort.signal.aborted) return;
      if (current) scheduleCheck();
      else job.abort.abort();
    }
    scheduleCheck();
    return () => {
      stopped = true;
      clearTimeout(timer);
    };
  }

  async function confirmRedisStop(jobId: string, grantId: string) {
    // This command is fenced by both IDs. An ambiguous response can be
    // retried without freeing the next worker or executing inference again.
    for (const delay of coordinatorRetryDelaysMs) {
      if (delay) await pause(delay);
      const confirmation = await redis
        .confirmStopped(jobId, grantId)
        .catch(() => undefined);
      if (confirmation === "released" || confirmation === "stale") return true;
    }
    return false;
  }

  async function releaseUndispatchedRedisGrant(jobId: string, grantId: string) {
    if (!(await confirmRedisStop(jobId, grantId))) {
      stoppedGrant = { jobId, redisGrants: [grantId] };
    }
  }

  async function reconcileStoppedGrant() {
    const stopped = stoppedGrant;
    if (!stopped) return;
    // Only the stopped worker's fence survives an outage. Its result is
    // already discarded, so a delayed settlement cannot publish it.
    if (stopped.durable) {
      const done = await settleStoppedMlGrantWithRetry(
        prisma,
        stopped.durable,
        "failed",
        clock,
      );
      if (done.status === "unavailable") return;
      if (done.status !== "finished") {
        stoppedGrant = undefined;
        return;
      }
      stopped.durable = undefined;
    }
    for (const id of stopped.redisGrants) {
      if (!(await confirmRedisStop(stopped.jobId, id))) return;
    }
    stoppedGrant = undefined;
  }

  async function drain() {
    if (stoppedGrant) {
      await reconcileStoppedGrant();
      return;
    }
    if (!pending.size && !claimRequest) return;
    try {
      // Retain an ambiguous grant through later scheduler passes, even
      // after its payload is gone. A new ID cannot recover the old grant.
      const request = (claimRequest ??= {
        grantId: randomUUID(),
        localJobIds: [...pending.keys()],
        // Redis enforces its independent deadline on its own clock.
        executionDeadline: clock().getTime() + 60_000,
      });
      let { grantId } = request;
      const { localJobIds, executionDeadline } = request;
      let unconfirmedRetryGrant: string | undefined;
      let grant: Awaited<ReturnType<typeof redis.claim>> | undefined;
      for (const delay of coordinatorRetryDelaysMs) {
        if (delay) await pause(delay);
        if (closed) break;
        grant = await redis.claim(grantId, localJobIds).catch(() => undefined);
        if (grant) break;
      }
      if (!grant) return;
      claimRequest = undefined;
      if (grant.status !== "claimed") return;
      const job = pending.get(grant.jobId);
      if (!job || job.abort.signal.aborted) {
        // Cancellation or expiry can remove the payload while Redis replies.
        // No worker has started for this grant.
        pending.delete(grant.jobId);
        await releaseUndispatchedRedisGrant(grant.jobId, grantId);
        return;
      }
      executing = { id: grant.jobId, job };
      pending.delete(grant.jobId);
      const projection: Parameters<typeof promoteMlJob>[1] = {
        jobId: grant.jobId,
        grantId,
        deadlineMs: executionDeadline,
        accessToken: job.accessToken,
        linkRevision: job.scope.linkRevision,
        signal: job.abort.signal,
        isCoordinatorCurrent: async (id) =>
          id === grant.jobId &&
          (await redis.canPublish(id, grantId)) === "current",
      };
      let promoted: Promotion = { status: "unavailable" };
      for (const delay of coordinatorRetryDelaysMs) {
        if (delay) await pause(delay);
        try {
          promoted = await promoteMlJob(prisma, projection, clock);
          break;
        } catch {
          // Retry only if PostgreSQL proves that this projection did not
          // leave a durable grant. No worker has been dispatched yet.
          const [slot] = await prisma.$queryRaw<
            Array<{ active_job_id: string | null }>
          >`SELECT active_job_id FROM ml_coordinator WHERE singleton = TRUE`;
          if (slot?.active_job_id !== null) return;
        }
      }
      if (promoted.status === "undispatched") {
        // No worker received this projection. Keep the exact fences for the
        // next sweep when PostgreSQL cannot confirm its settlement yet.
        stoppedGrant = {
          jobId: grant.jobId,
          redisGrants: [grantId],
          durable: promoted.grant,
        };
        return;
      }
      if (promoted.status !== "running") {
        const slotEmpty = await prisma.$transaction(async (tx) => {
          const [slot] = await tx.$queryRaw<
            Array<{ active_job_id: string | null }>
          >`SELECT active_job_id FROM ml_coordinator WHERE singleton = TRUE FOR UPDATE`;
          return slot?.active_job_id === null;
        });
        if (slotEmpty)
          await releaseUndispatchedRedisGrant(grant.jobId, grantId);
        return;
      }

      const inferWithRetry: TextInference = async (text, execution) => {
        const firstGrant = grantId;
        let firstStopped = false;
        const first = await infer(text, {
          ...execution,
          isCurrent: async () =>
            !firstStopped && (await execution.isCurrent()) && !firstStopped,
        }).finally(() => {
          firstStopped = true;
        });
        if (first !== nluStoppedBeforeInference) return first;
        if (
          !(await currentExecution(execution)) ||
          !(await authorizeExecutionScope(
            prisma,
            job.accessToken,
            job.scope,
            clock,
          ))
        )
          return null;

        const nextGrant = randomUUID();
        const retried = await redis
          .retryAfterStop(grant.jobId, firstGrant, nextGrant, {
            cause: "safe-transient",
            previousAttemptStopped: true,
            authorizationCurrent: true,
            effectsExcluded: true,
            inputStillAvailable: true,
          })
          .catch(() => {
            // Redis may already hold the replacement grant. No worker may
            // use it without confirmation, but the stopped host owns both IDs.
            unconfirmedRetryGrant = nextGrant;
            return undefined;
          });
        if (retried?.status !== "retried") return null;
        grantId = nextGrant;
        if (
          retried.deadlineMs !== grant.deadlineMs ||
          !(await currentExecution(execution)) ||
          !(await authorizeExecutionScope(
            prisma,
            job.accessToken,
            job.scope,
            clock,
          ))
        )
          return null;
        const second = await infer(text, execution);
        return second === nluStoppedBeforeInference ? null : second;
      };
      const stopWatching = watchExecution(grant.jobId, job);
      let voiceResult: VoiceOutcome = voiceUnavailable;
      let textResult:
        Awaited<ReturnType<NluReviewSession["prepare"]>> | undefined;
      try {
        if (job.kind === "text" && promoted.kind === "NLU") {
          // A reload may lose the browser's continuation, but never restore one
          // across sessions or from persisted transcript content.
          if (job.conversationId && job.continuationId === null) {
            for (const [id, entry] of historyContinuations) {
              if (
                entry.sessionId === job.scope.sessionId &&
                entry.conversationId === job.conversationId
              ) {
                job.continuationId = id;
                break;
              }
            }
          }
          const review = new NluReviewSession();
          textResult = await review.prepare(
            bindRunningText(
              prisma,
              promoted.dispatch,
              job.accessToken,
              job.text,
              job.controls,
              inferWithRetry,
              clock,
              job.continuationId,
            ),
          );
          if (
            textResult.status !== "unavailable" &&
            !job.abort.signal.aborted &&
            results.size < 1000
          ) {
            results.set(grant.jobId, {
              scope: job.scope,
              value: textResult,
              review,
              published: false,
            });
            const expires = setTimeout(
              () => discardResult(grant.jobId),
              terminalRetentionMs,
            );
            expires.unref();
          } else review.close();
        } else if (job.kind === promoted.kind) {
          voiceResult = await job
            .run(promoted.dispatch, inferWithRetry)
            .catch(() => voiceUnavailable);
        }
      } finally {
        stopWatching();
      }
      const outcome = (textResult ?? voiceResult).status;
      // The worker promise settles only after the child has stopped.
      const done = await settleStoppedMlGrantWithRetry(
        prisma,
        promoted.dispatch,
        job.abort.signal.aborted ||
          outcome === "unavailable" ||
          outcome === "stale" ||
          outcome === "invalid"
          ? "failed"
          : "succeeded",
        clock,
      );
      if (done.status !== "finished") {
        discardResult(grant.jobId);
        if (done.status === "unavailable") {
          const { jobId, generation, executionToken } = promoted.dispatch;
          stoppedGrant = {
            jobId,
            redisGrants: unconfirmedRetryGrant
              ? [grantId, unconfirmedRetryGrant]
              : [grantId],
            durable: { jobId, generation, executionToken },
          };
        }
        return;
      }
      if (done.terminal !== "SUCCEEDED") discardResult(grant.jobId);
      // Feedback and proposal actions become available after the history write.
      // Keep the Redis grant during this write so another host cannot claim it.
      if (
        done.terminal === "SUCCEEDED" &&
        !closed &&
        !job.abort.signal.aborted &&
        job.kind === "text" &&
        textResult
      ) {
        const saved = await storeHistory(job, textResult).catch(
          () => undefined,
        );
        const result = results.get(grant.jobId);
        if (result && job.conversationId !== undefined)
          result.conversationId = saved ?? null;
      }
      const originalReleased = await confirmRedisStop(grant.jobId, grantId);
      const replacementReleased =
        !unconfirmedRetryGrant ||
        (await confirmRedisStop(grant.jobId, unconfirmedRetryGrant));
      if (!originalReleased || !replacementReleased) {
        discardResult(grant.jobId);
        stoppedGrant = {
          jobId: grant.jobId,
          redisGrants: [
            ...(!originalReleased ? [grantId] : []),
            ...(!replacementReleased && unconfirmedRetryGrant
              ? [unconfirmedRetryGrant]
              : []),
          ],
        };
        return;
      }
      const result = results.get(grant.jobId);
      if (result) result.published = true;
      if (job.kind !== "text" && !closed && !job.abort.signal.aborted) {
        if (
          done.terminal === "SUCCEEDED" ||
          outcome === "stale" ||
          outcome === "invalid"
        )
          job.complete(voiceResult);
      }
    } catch {
      if (executing) discardResult(executing.id);
      // An unverified stop or coordinator failure cannot release the slot.
    } finally {
      const job = executing?.job;
      if (job && job.kind !== "text") job.complete(voiceUnavailable);
      executing = undefined;
    }
  }

  async function discardWaiting(
    id: string,
    accessToken: string,
    account: string,
  ) {
    await cancelMlJob(prisma, accessToken, id, clock).catch(() => {});
    await cancelRedisJob(id, account);
  }

  async function cancelRedisJob(id: string, account: string) {
    // Redis cancellation is scoped to the same job and account. A retry
    // after a lost reply either removes the reservation or finds it gone.
    for (const delay of coordinatorRetryDelaysMs) {
      if (delay) await pause(delay);
      const cancelled = await redis.cancel(id, account).catch(() => undefined);
      if (cancelled !== undefined) return;
    }
  }

  async function admitJob(
    accessToken: string,
    ownerId: string,
    kind: "NLU" | "STT",
    makeJob: (base: QueuedScope) => QueuedJob | undefined,
  ) {
    let queuedAt = 0;
    let reservation: { id: string; account: string } | undefined;
    try {
      const admitted = await admitMlJob(
        prisma,
        accessToken,
        { ownerId, kind },
        clock,
        {
          async admit(jobId, actorId) {
            if (closed) return "unavailable";
            queuedAt = clock().getTime();
            const account = opaqueAccount(actorId);
            // Record the opaque identity before sending. A lost reply does
            // not prove that Redis failed to enqueue it.
            reservation = { id: jobId, account };
            const decision = await redis.admit(jobId, account);
            if (decision !== "admitted") reservation = undefined;
            if (decision === "global-limit" || decision === "account-limit")
              return "saturated";
            return decision === "admitted" ? "admitted" : "unavailable";
          },
        },
      );
      if (admitted.status !== "admitted" || !admitted.scope) return admitted;
      if (!reservation) return { status: "unavailable" as const };
      const job = makeJob({
        accessToken,
        scope: admitted.scope,
        account: reservation.account,
        abort: new AbortController(),
      });
      if (closed || !job || job.abort.signal.aborted) return voiceUnavailable;
      pending.set(admitted.jobId, job);
      reservation = undefined;
      const expire = setTimeout(
        () => {
          pending.get(admitted.jobId)?.abort.abort();
          pending.delete(admitted.jobId);
        },
        Math.max(0, queuedAt + 60_000 - clock().getTime()),
      );
      expire.unref();
      return { status: "admitted" as const, jobId: admitted.jobId };
    } catch {
      return { status: "unavailable" as const };
    } finally {
      if (reservation)
        await discardWaiting(reservation.id, accessToken, reservation.account);
    }
  }

  async function submitJob(...args: Parameters<typeof admitJob>) {
    if (closed) return voiceUnavailable;
    const admission = admitJob(...args);
    admissions.add(admission);
    try {
      return await admission;
    } finally {
      admissions.delete(admission);
      schedule();
    }
  }

  function revokeVoice(id: string) {
    const voice = voices.get(id);
    if (!voice) return;
    voices.delete(id);
    clearTimeout(voice.expires);
    voice.cancel.abort();
    voice.review.close();
  }

  async function voiceFor(accessToken: string, rawId: unknown) {
    const parsed = identifier.safeParse(rawId);
    if (!parsed.success || closed) return;
    const id = parsed.data;
    const voice = voices.get(id);
    if (
      !voice ||
      !(await authorizeExecutionScope(prisma, accessToken, voice.scope, clock))
    )
      return;
    return voices.get(id) === voice ? { id, voice } : undefined;
  }

  async function runVoice(
    accessToken: string,
    rawId: unknown,
    kind: QueuedVoice["kind"],
    requestSignal: AbortSignal,
    run: (
      review: VoiceReviewSession,
      dispatch: Dispatch,
      infer: TextInference,
    ) => Promise<VoiceOutcome>,
  ) {
    const current = await voiceFor(accessToken, rawId);
    if (!current || current.voice.running || requestSignal.aborted)
      return voiceUnavailable;
    const { voice } = current;
    voice.running = true;
    try {
      const signal = AbortSignal.any([requestSignal, voice.cancel.signal]);
      let complete!: (value: VoiceOutcome) => void;
      const done = new Promise<VoiceOutcome>((resolve) => {
        complete = resolve;
      });
      let jobAbort: AbortController | undefined;
      const admitted = await submitJob(
        accessToken,
        voice.scope.ownerId,
        kind,
        (base) => {
          if (
            signal.aborted ||
            base.scope.actorId !== voice.scope.actorId ||
            base.scope.sessionId !== voice.scope.sessionId ||
            base.scope.linkRevision !== voice.scope.linkRevision
          )
            return;
          jobAbort = base.abort;
          return {
            ...base,
            kind,
            run: (dispatch, retry) => run(voice.review, dispatch, retry),
            complete,
          };
        },
      );
      if (admitted.status !== "admitted" || !jobAbort) return voiceUnavailable;
      const abort = jobAbort;
      const { jobId } = admitted;
      const stop = () => {
        abort.abort();
        pending.delete(jobId);
        void discardWaiting(
          jobId,
          accessToken,
          opaqueAccount(voice.scope.actorId),
        );
      };
      const abortJob = () => complete(voiceUnavailable);
      abort.signal.addEventListener("abort", abortJob, { once: true });
      signal.addEventListener("abort", stop, { once: true });
      try {
        if (signal.aborted) stop();
        if (abort.signal.aborted) abortJob();
        const result = await done;
        if (result.status !== "heard") return result;
        // No mutation before the STT grant is released. Keep the per-voice
        // lock until reauthorization and the existing proposal transaction end.
        if (
          signal.aborted ||
          (await voiceFor(accessToken, rawId))?.voice !== voice ||
          signal.aborted
        )
          return voiceUnavailable;
        return await result.apply();
      } finally {
        signal.removeEventListener("abort", stop);
        abort.signal.removeEventListener("abort", abortJob);
      }
    } finally {
      voice.running = false;
    }
  }

  const voice = transcribe
    ? {
        async configure(
          accessToken: string,
          settings: unknown,
          signal: AbortSignal,
        ) {
          if (closed || voices.size >= 1000 || signal.aborted)
            return voiceUnavailable;
          const scope = await prisma.$transaction(async (tx) => {
            const actor = await authenticateAccessToken(tx, accessToken, clock);
            if (
              !actor ||
              !(await authorizedScope(tx, actor.userId, actor.userId))
            )
              return;
            return {
              actorId: actor.userId,
              ownerId: actor.userId,
              sessionId: actor.sessionId,
              linkRevision: null,
            };
          });
          if (!scope) return voiceUnavailable;
          let handsFree = false;
          let preferences = settings;
          if (
            settings &&
            typeof settings === "object" &&
            Object.hasOwn(settings, "handsFree")
          ) {
            const { handsFree: requested, ...rest } = settings as Record<
              string,
              unknown
            >;
            if (requested !== true) return voiceUnavailable;
            handsFree = true;
            preferences = rest;
          }
          const id = randomUUID();
          const review = new VoiceReviewSession(
            prisma,
            scope,
            clock,
            input.ariPersonalizationEnabled ? personalization : undefined,
            id,
            handsFree,
          );
          const configured = await review.configure(accessToken, preferences);
          if (
            configured.status !== "configured" ||
            closed ||
            signal.aborted ||
            voices.size >= 1000
          ) {
            review.close();
            return voiceUnavailable;
          }
          const expires = setTimeout(() => revokeVoice(id), 30 * 60_000);
          expires.unref();
          voices.set(id, {
            review,
            scope,
            expires,
            cancel: new AbortController(),
            running: false,
          });
          return {
            ...configured,
            id,
            ...(input.transcribeLive ? { live: true } : {}),
            ...(input.learnVoice && !input.ariPersonalizationEnabled
              ? { corrections: true }
              : {}),
          };
        },
        transcribe(
          accessToken: string,
          id: unknown,
          revision: number,
          open: () => Readable,
          signal: AbortSignal,
        ) {
          return runVoice(accessToken, id, "STT", signal, (review, dispatch) =>
            review.transcribe(
              dispatch,
              accessToken,
              revision,
              open,
              transcribe,
            ),
          );
        },
        async stream(
          accessToken: string,
          id: unknown,
          turnId: unknown,
          body: unknown,
          signal: AbortSignal,
        ) {
          const worker = input.transcribeLive;
          const revision = liveStart.safeParse(body);
          const turn = identifier.safeParse(turnId);
          if (!worker || !revision.success || !turn.success)
            return { status: "invalid" } as const;
          const current = await voiceFor(accessToken, id);
          if (
            !current ||
            current.voice.live ||
            current.voice.running ||
            signal.aborted
          )
            return voiceUnavailable;
          const entry = {
            turnId: turn.data,
            audio: new PassThrough({ highWaterMark: 16384 }),
            cancel: new AbortController(),
            ready: false,
            ended: false,
            seq: 0,
            length: 0,
            partial: "",
          };
          current.voice.live = entry;
          const liveSignal = AbortSignal.any([
            signal,
            entry.cancel.signal,
            current.voice.cancel.signal,
          ]);
          const expiry = setTimeout(() => entry.cancel.abort(), 65_000);
          expiry.unref();
          try {
            return await runVoice(
              accessToken,
              id,
              "STT",
              liveSignal,
              (review, dispatch) => {
                const open = () => {
                  entry.ready = true;
                  return entry.audio;
                };
                const recognize: WavTranscription = (audio, execution) =>
                  worker(audio, execution, (text) => {
                    if (!execution.signal.aborted && !liveSignal.aborted)
                      entry.partial = text;
                  });
                return revision.data.proposalId
                  ? review.hearConfirmation(
                      dispatch,
                      accessToken,
                      revision.data.revision,
                      revision.data.proposalId,
                      open,
                      recognize,
                    )
                  : review.transcribe(
                      dispatch,
                      accessToken,
                      revision.data.revision,
                      open,
                      recognize,
                    );
              },
            );
          } finally {
            clearTimeout(expiry);
            entry.partial = "";
            entry.audio.destroy();
            if (current.voice.live === entry) current.voice.live = undefined;
          }
        },
        async streamControl(
          accessToken: string,
          id: unknown,
          turnId: unknown,
          body: unknown,
        ) {
          const turn = identifier.safeParse(turnId);
          const parsed = liveControl.safeParse(body);
          if (!turn.success || !parsed.success)
            return { status: "invalid" } as const;
          const current = await voiceFor(accessToken, id);
          if (!current) return voiceUnavailable;
          const entry = current.voice.live;
          if (!entry || entry.turnId !== turn.data || !entry.ready)
            return { status: "waiting" } as const;
          if (
            entry.ended ||
            entry.audio.destroyed ||
            entry.cancel.signal.aborted
          )
            return voiceUnavailable;
          const value = parsed.data;
          if (value.action !== "state" && value.seq !== entry.seq)
            return { status: "invalid" } as const;
          if (value.action === "frame") {
            const pcm = Buffer.from(value.pcm, "base64");
            if (
              !pcm.length ||
              pcm.length > 8192 ||
              pcm.length % 2 ||
              pcm.toString("base64") !== value.pcm ||
              entry.length + pcm.length > 60 * 16_000 * 2 ||
              entry.audio.writableLength +
                entry.audio.readableLength +
                pcm.length >
                32768
            ) {
              entry.cancel.abort();
              return { status: "invalid" } as const;
            }
            entry.seq++;
            entry.length += pcm.length;
            entry.audio.write(pcm);
          } else if (value.action === "finish") {
            entry.ended = true;
            entry.audio.end();
          }
          return { status: "ready", text: entry.partial } as const;
        },
        async contribute(
          accessToken: string,
          id: unknown,
          body: unknown,
          signal: AbortSignal,
        ) {
          const learn = input.ariPersonalizationEnabled
            ? undefined
            : input.learnVoice;
          if (!learn) return voiceUnavailable;
          const value = correction.safeParse(body);
          if (!value.success) return { status: "invalid" } as const;
          const { proposalId, category } = value.data;
          return runVoice(accessToken, id, "NLU", signal, (review, dispatch) =>
            review.contribute(dispatch, proposalId, category, learn),
          );
        },
        async confirm(
          accessToken: string,
          id: unknown,
          revision: number,
          rawProposal: unknown,
          open: () => Readable,
          signal: AbortSignal,
        ) {
          const proposal = identifier.safeParse(rawProposal);
          if (!proposal.success) return { status: "invalid" } as const;
          return runVoice(accessToken, id, "STT", signal, (review, dispatch) =>
            review.hearConfirmation(
              dispatch,
              accessToken,
              revision,
              proposal.data,
              open,
              transcribe,
            ),
          );
        },
        async prepare(
          accessToken: string,
          id: unknown,
          body: unknown,
          signal: AbortSignal,
        ) {
          const parsed = voicePreparation.safeParse(body);
          if (!parsed.success) return { status: "invalid" } as const;
          return runVoice(
            accessToken,
            id,
            "NLU",
            signal,
            (review, dispatch, retry) =>
              review.prepareReviewed(dispatch, accessToken, parsed.data, retry),
          );
        },
        async click(accessToken: string, id: unknown, body: unknown) {
          const current = await voiceFor(accessToken, id);
          return current && !current.voice.running
            ? current.voice.review.click(accessToken, body)
            : voiceUnavailable;
        },
        async chooseAlternative(
          accessToken: string,
          id: unknown,
          body: unknown,
        ) {
          const choice = z
            .strictObject({
              proposalId: z.uuid(),
              startsAt: z.iso.datetime({ precision: 3 }),
            })
            .safeParse(body);
          const current = await voiceFor(accessToken, id);
          return current && !current.voice.running && choice.success
            ? current.voice.review.chooseAlternative(
                accessToken,
                choice.data.proposalId,
                choice.data.startsAt,
              )
            : voiceUnavailable;
        },
        async revoke(accessToken: string, id: unknown) {
          const current = await voiceFor(accessToken, id);
          if (current) revokeVoice(current.id);
        },
      }
    : undefined;

  return {
    voice,
    learning: {
      async state(accessToken: string, body?: unknown) {
        if (closed) return { status: "unavailable" } as const;
        const parsed =
          body === undefined ? undefined : learningAction.safeParse(body);
        if (parsed && !parsed.success) return { status: "invalid" } as const;
        if (!input.ariPersonalizationEnabled) {
          const actor = await prisma.$transaction((tx) =>
            authenticateAccessToken(tx, accessToken, clock),
          );
          return actor
            ? ({ status: "ok", enabled: false, available: false } as const)
            : ({ status: "unauthorized" } as const);
        }
        const action = parsed?.success ? parsed.data.action : undefined;
        const result = await (action === "enable"
          ? personalization.enable(accessToken)
          : action === "pause"
            ? personalization.pause(accessToken)
            : action === "erase"
              ? personalization.erase(accessToken)
              : personalization.get(accessToken));
        return result.status === "ok"
          ? ({
              status: "ok",
              enabled: result.enabled,
              available: true,
            } as const)
          : result;
      },
    },
    async submit(accessToken: string, body: unknown) {
      if (closed) return voiceUnavailable;
      const parsed = textSubmission.safeParse(body);
      if (!parsed.success) return { status: "invalid" as const };
      return submitJob(accessToken, parsed.data.ownerId, "NLU", (base) => ({
        ...base,
        ...parsed.data,
        kind: "text",
      }));
    },
    /** Discard volatile turns without freeing a worker that has not stopped. */
    close() {
      if (closing) return closing;
      closed = true;
      clearTimeout(scheduled);
      scheduled = undefined;
      executing?.job.abort.abort();
      for (const id of voices.keys()) revokeVoice(id);
      for (const id of results.keys()) discardResult(id);
      historyContinuations.clear();
      const waiting = [...pending];
      pending.clear();
      for (const [, job] of waiting) job.abort.abort();
      closing = Promise.allSettled([
        ...admissions,
        ...waiting.map(([id, job]) =>
          discardWaiting(id, job.accessToken, job.account),
        ),
        running,
      ]).then(async () => {
        await reconcileStoppedGrant();
        if (!claimRequest) return;
        // Every possible job is local to the original claim, and drain
        // never promoted it. Confirm the exact pair without claiming work.
        const { grantId, localJobIds } = claimRequest;
        claimRequest = undefined;
        await Promise.all(
          localJobIds.map((id) => confirmRedisStop(id, grantId)),
        );
      });
      return closing;
    },
    async poll(accessToken: string, jobId: string) {
      const status = await getMlJobStatus(prisma, accessToken, jobId, clock);
      const result = results.get(jobId);
      if (status.status !== "SUCCEEDED" || !result) return status;
      const authorized = await authorizeExecutionScope(
        prisma,
        accessToken,
        result.scope,
        clock,
      );
      if (!authorized || results.get(jobId) !== result)
        return { status: "not-found" };
      return result.published
        ? {
            ...status,
            result:
              result.conversationId === undefined
                ? result.value
                : { ...result.value, conversationId: result.conversationId },
          }
        : { status: "RUNNING" };
    },
    async click(accessToken: string, jobId: string, event: unknown) {
      const status = await getMlJobStatus(prisma, accessToken, jobId, clock);
      const result = results.get(jobId);
      if (
        status.status !== "SUCCEEDED" ||
        !result?.published ||
        !(await authorizeExecutionScope(
          prisma,
          accessToken,
          result.scope,
          clock,
        )) ||
        results.get(jobId) !== result
      )
        return { status: "unavailable" as const };
      const clicked = await result.review.click(accessToken, event);
      if (clicked.status !== "overlap" || result.value.status !== "review")
        return clicked;
      const selection = z.object({ proposalId: z.uuid() }).safeParse(event);
      const proposal = selection.success
        ? result.value.views.find(
            (view) => view.proposalId === selection.data.proposalId,
          )
        : undefined;
      if (
        !proposal ||
        proposal.scope !== "OWN" ||
        proposal.action !== "CREATE_EVENT" ||
        !("fields" in proposal)
      )
        return clicked;
      const snapshot = ariTimeSnapshot(proposal.fields);
      if (!snapshot) return clicked;
      const alternatives = await suggestAriSlots(
        prisma,
        accessToken,
        result.scope,
        snapshot,
        clock,
      );
      return results.get(jobId) === result &&
        proposal.expiresAt > clock().getTime()
        ? { ...clicked, alternatives }
        : voiceUnavailable;
    },
    feedback: input.feedbackEnabled
      ? async (accessToken: string, rawJobId: string, body: unknown) => {
          const jobId = identifier.safeParse(rawJobId);
          const value = nluFeedbackInput.safeParse(body);
          if (!jobId.success || !value.success)
            return { status: "invalid" as const };
          const id = jobId.data;
          const result = results.get(id);
          if (!result?.published) {
            const { status } = await getMlJobStatus(
              prisma,
              accessToken,
              id,
              clock,
            );
            if (status === "unauthorized" || status === "unavailable")
              return { status } as const;
            return { status: "not-found" as const };
          }
          return recordNluFeedback(
            prisma,
            accessToken,
            result?.scope,
            id,
            value.data,
            clock,
            terminalRetentionMs,
            () => !closed && results.get(id) === result,
          );
        }
      : undefined,
    async cancel(accessToken: string, jobId: string) {
      const result = await cancelMlJobForActor(
        prisma,
        accessToken,
        jobId,
        clock,
      );
      const { status } = result;
      if (!("actorId" in result)) return { status };

      const id = jobId.toLowerCase();
      const job = executing?.id === id ? executing.job : pending.get(id);
      if (job) {
        job.abort.abort();
        if (status === "cancelled") pending.delete(id);
      }
      discardResult(id);
      await cancelRedisJob(id, opaqueAccount(result.actorId));
      return { status };
    },
  };
}
